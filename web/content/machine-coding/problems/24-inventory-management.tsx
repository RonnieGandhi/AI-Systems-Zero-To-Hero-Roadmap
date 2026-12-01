import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Inventory Management";
export const summary = "Design a highly concurrent inventory management system for e-commerce platforms featuring two-phase stock reservations with TTL expirations, and Observer-driven low-stock threshold alerts.";
export const category = "Commerce";
export const difficulty = 4;
export const keyFocus = "Two-Phase Reservation, TTL Cleanup, Observer Pattern, Thread-Safe Inventory Decrements";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

interface InventoryObserver {
    void onLowStock(String productId, int availableQty);
}

class RestockAlertSystem implements InventoryObserver {
    @Override
    public void onLowStock(String productId, int availableQty) {
        System.out.println(String.format("[Alert] Product %s is running low on stock! Current: %d", productId, availableQty));
    }
}

class Product {
    private final String id;
    private final String name;
    private int availableQty;
    private int reservedQty;
    private final int lowStockThreshold;
    private final List<InventoryObserver> observers = new CopyOnWriteArrayList<>();
    private final ReentrantLock lock = new ReentrantLock();

    public Product(String id, String name, int initialQty, int threshold) {
        this.id = id;
        this.name = name;
        this.availableQty = initialQty;
        this.reservedQty = 0;
        this.lowStockThreshold = threshold;
    }

    public String getId() { return id; }
    public String getName() { return name; }
    
    public int getAvailableQty() {
        lock.lock();
        try { return availableQty; } finally { lock.unlock(); }
    }

    public void addObserver(InventoryObserver obs) { observers.add(obs); }

    public boolean reserve(int qty) {
        lock.lock();
        try {
            if (availableQty >= qty) {
                availableQty -= qty;
                reservedQty += qty;
                checkThreshold();
                return true;
            }
            return false;
        } finally {
            lock.unlock();
        }
    }

    public void confirm(int qty) {
        lock.lock();
        try {
            reservedQty = Math.max(0, reservedQty - qty);
        } finally {
            lock.unlock();
        }
    }

    public void release(int qty) {
        lock.lock();
        try {
            reservedQty = Math.max(0, reservedQty - qty);
            availableQty += qty;
        } finally {
            lock.unlock();
        }
    }

    public void restock(int qty) {
        lock.lock();
        try {
            availableQty += qty;
        } finally {
            lock.unlock();
        }
    }

    private void checkThreshold() {
        if (availableQty <= lowStockThreshold) {
            for (InventoryObserver obs : observers) {
                obs.onLowStock(id, availableQty);
            }
        }
    }
}

class Reservation {
    private final String id;
    private final String productId;
    private final int quantity;
    private final long expiryTime;

    public Reservation(String id, String productId, int qty, long ttlMs) {
        this.id = id;
        this.productId = productId;
        this.quantity = qty;
        this.expiryTime = System.currentTimeMillis() + ttlMs;
    }

    public String getId() { return id; }
    public String getProductId() { return productId; }
    public int getQuantity() { return quantity; }
    public boolean isExpired() { return System.currentTimeMillis() > expiryTime; }
}

class InventoryService {
    private final Map<String, Product> products = new ConcurrentHashMap<>();
    private final Map<String, Reservation> reservations = new ConcurrentHashMap<>();
    private final ScheduledExecutorService scheduler = Executors.newSingleThreadScheduledExecutor();

    public InventoryService() {
        scheduler.scheduleAtFixedRate(this::cleanExpiredReservations, 100, 100, TimeUnit.MILLISECONDS);
    }

    public void addProduct(Product p) { products.put(p.getId(), p); }

    public boolean reserveStock(String reservationId, String productId, int qty, long ttlMs) {
        Product p = products.get(productId);
        if (p != null && p.reserve(qty)) {
            reservations.put(reservationId, new Reservation(reservationId, productId, qty, ttlMs));
            return true;
        }
        return false;
    }

    public boolean confirmPurchase(String reservationId) {
        Reservation res = reservations.remove(reservationId);
        if (res != null && !res.isExpired()) {
            Product p = products.get(res.getProductId());
            if (p != null) {
                p.confirm(res.getQuantity());
                System.out.println("[Service] Purchase confirmed for Reservation: " + reservationId);
                return true;
            }
        }
        return false;
    }

    private void cleanExpiredReservations() {
        for (Reservation res : reservations.values()) {
            if (res.isExpired()) {
                if (reservations.remove(res.getId()) != null) {
                    Product p = products.get(res.getProductId());
                    if (p != null) {
                        p.release(res.getQuantity());
                        System.out.println(String.format("[TTL Cleanup] Released expired Reservation %s (%d units of %s)",
                                res.getId(), res.getQuantity(), p.getName()));
                    }
                }
            }
        }
    }

    public void shutdown() {
        scheduler.shutdown();
    }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        System.out.println("=== Inventory Management Simulation ===");
        InventoryService service = new InventoryService();
        RestockAlertSystem alertSystem = new RestockAlertSystem();

        Product laptop = new Product("PROD-01", "MacBook Pro", 6, 2);
        laptop.addObserver(alertSystem);
        service.addProduct(laptop);

        // Reserve Stock - Success
        boolean r1 = service.reserveStock("RES-101", "PROD-01", 3, 200); // 200ms expiry
        System.out.println("Reservation RES-101: " + (r1 ? "SUCCESS" : "FAILED"));

        // Reserve Stock - Triggers Low Stock Alert
        boolean r2 = service.reserveStock("RES-102", "PROD-01", 2, 1000);
        System.out.println("Reservation RES-102: " + (r2 ? "SUCCESS" : "FAILED"));

        // Let RES-101 expire (TTL)
        Thread.sleep(300);

        // Confirm RES-102 Purchase
        service.confirmPurchase("RES-102");

        service.shutdown();
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export interface InventoryObserver {
  onLowStock(productId: string, availableQty: number): void;
}

export class RestockAlertSystem implements InventoryObserver {
  public onLowStock(productId: string, availableQty: number): void {
    console.log(\`[Alert] Product \${productId} is running low! Remaining: \${availableQty}\`);
  }
}

export class Product {
  public reservedQty = 0;
  private observers: InventoryObserver[] = [];

  constructor(
    public readonly id: string,
    public readonly name: string,
    public availableQty: number,
    private readonly lowStockThreshold: number
  ) {}

  public addObserver(obs: InventoryObserver): void {
    this.observers.push(obs);
  }

  public reserve(qty: number): boolean {
    if (this.availableQty >= qty) {
      this.availableQty -= qty;
      this.reservedQty += qty;
      this.checkThreshold();
      return true;
    }
    return false;
  }

  public confirm(qty: number): void {
    this.reservedQty = Math.max(0, this.reservedQty - qty);
  }

  public release(qty: number): void {
    this.reservedQty = Math.max(0, this.reservedQty - qty);
    this.availableQty += qty;
  }

  private checkThreshold(): void {
    if (this.availableQty <= this.lowStockThreshold) {
      this.observers.forEach((obs) => obs.onLowStock(this.id, this.availableQty));
    }
  }
}

export class Reservation {
  public expiryTime: number;
  constructor(
    public readonly id: string,
    public readonly productId: string,
    public readonly quantity: number,
    ttlMs: number
  ) {
    this.expiryTime = Date.now() + ttlMs;
  }

  public isExpired(): boolean {
    return Date.now() > this.expiryTime;
  }
}

export class InventoryService {
  private products = new Map<string, Product>();
  private reservations = new Map<string, Reservation>();
  private intervalId: any;

  constructor() {
    this.intervalId = setInterval(() => this.cleanExpiredReservations(), 100);
  }

  public addProduct(p: Product): void {
    this.products.set(p.id, p);
  }

  public reserveStock(reservationId: string, productId: string, qty: number, ttlMs: number): boolean {
    const p = this.products.get(productId);
    if (p && p.reserve(qty)) {
      this.reservations.set(reservationId, new Reservation(reservationId, productId, qty, ttlMs));
      return true;
    }
    return false;
  }

  public confirmPurchase(reservationId: string): boolean {
    const res = this.reservations.get(reservationId);
    if (res && !res.isExpired()) {
      const p = this.products.get(res.productId);
      if (p) {
        p.confirm(res.quantity);
        this.reservations.delete(reservationId);
        return true;
      }
    }
    return false;
  }

  private cleanExpiredReservations(): void {
    this.reservations.forEach((res, key) => {
      if (res.isExpired()) {
        const p = this.products.get(res.productId);
        if (p) {
          p.release(res.quantity);
          this.reservations.delete(key);
          console.log(\`[TTL Expired] Released reservation \${key} for product \${p.name}\`);
        }
      }
    });
  }

  public shutdown(): void {
    clearInterval(this.intervalId);
  }
}

export function runDriver(): void {
  const service = new InventoryService();
  const alertSys = new RestockAlertSystem();

  const phone = new Product("PHONE-01", "iPhone 15", 5, 2);
  phone.addObserver(alertSys);
  service.addProduct(phone);

  service.reserveStock("RES-1", "PHONE-01", 4, 100); // Exceeds threshold -> Alert

  // Let the background reaper run once, then stop it so the process exits cleanly.
  setTimeout(() => service.shutdown(), 400);
}


// Run the demo (directly executable).
runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import time
import threading
from threading import Lock, Thread

class InventoryObserver:
    def on_low_stock(self, product_id: str, available_qty: int): pass

class RestockAlertSystem(InventoryObserver):
    def on_low_stock(self, product_id: str, available_qty: int):
        print(f"[Alert] Product {product_id} is running low! Remaining: {available_qty}")

class Product:
    def __init__(self, product_id: str, name: str, initial_qty: int, threshold: int):
        self.id = product_id
        self.name = name
        self.available_qty = initial_qty
        self.reserved_qty = 0
        self.threshold = threshold
        self.observers = []
        self._lock = Lock()

    def add_observer(self, obs: InventoryObserver):
        self.observers.append(obs)

    def reserve(self, qty: int) -> bool:
        with self._lock:
            if self.available_qty >= qty:
                self.available_qty -= qty
                self.reserved_qty += qty
                self._check_threshold()
                return True
            return False

    def confirm(self, qty: int):
        with self._lock:
            self.reserved_qty = max(0, self.reserved_qty - qty)

    def release(self, qty: int):
        with self._lock:
            self.reserved_qty = max(0, self.reserved_qty - qty)
            self.available_qty += qty

    def _check_threshold(self):
        if self.available_qty <= self.threshold:
            for obs in self.observers:
                obs.on_low_stock(self.id, self.available_qty)

class Reservation:
    def __init__(self, res_id: str, product_id: str, qty: int, ttl_ms: int):
        self.id = res_id
        self.product_id = product_id
        self.quantity = qty
        self.expiry_time = time.time() + (ttl_ms / 1000.0)

    def is_expired(self) -> bool:
        return time.time() > self.expiry_time

class InventoryService:
    def __init__(self):
        self.products = {}
        self.reservations = {}
        self._lock = Lock()
        self.running = True
        self.cleanup_thread = Thread(target=self._cleanup_loop, daemon=True)
        self.cleanup_thread.start()

    def add_product(self, p: Product):
        with self._lock:
            self.products[p.id] = p

    def reserve_stock(self, res_id: str, product_id: str, qty: int, ttl_ms: int) -> bool:
        with self._lock:
            p = self.products.get(product_id)
        if p and p.reserve(qty):
            with self._lock:
                self.reservations[res_id] = Reservation(res_id, product_id, qty, ttl_ms)
            return True
        return False

    def confirm_purchase(self, res_id: str) -> bool:
        with self._lock:
            res = self.reservations.get(res_id)
            if res and not res.is_expired():
                p = self.products.get(res.product_id)
                if p:
                    p.confirm(res.quantity)
                    del self.reservations[res_id]
                    return True
        return False

    def _cleanup_loop(self):
        while self.running:
            time.sleep(0.1)
            with self._lock:
                for key, res in list(self.reservations.items()):
                    if res.is_expired():
                        p = self.products.get(res.product_id)
                        if p:
                            p.release(res.quantity)
                        del self.reservations[key]
                        print(f"[TTL Cleanup] Expired Reservation: {key}")

    def shutdown(self):
        self.running = False
if __name__ == "__main__":
    print("=== Inventory Management Simulation ===")
    service = InventoryService()
    alert_system = RestockAlertSystem()

    laptop = Product("PROD-01", "MacBook Pro", 6, 2)
    laptop.add_observer(alert_system)
    service.add_product(laptop)

    # Reserve Stock - Success
    r1 = service.reserve_stock("RES-101", "PROD-01", 3, 200) # 200ms expiry
    print(f"Reservation RES-101: {'SUCCESS' if r1 else 'FAILED'}")

    # Reserve Stock - Triggers Low Stock Alert
    r2 = service.reserve_stock("RES-102", "PROD-01", 2, 1000)
    print(f"Reservation RES-102: {'SUCCESS' if r2 else 'FAILED'}")

    # Let RES-101 expire (TTL)
    time.sleep(0.3)

    # Confirm RES-102 Purchase
    service.confirm_purchase("RES-102")

    service.shutdown()
`;

export const content: ProblemContent = {
  slug: "24-inventory-management",
  quickCard: {
    kind: "lld",
    entities: [
      "InventoryService",
      "Product",
      "Reservation",
      "InventoryObserver",
      "RestockAlertSystem",
    ],
    patterns: [
      { pattern: "Two-phase soft hold", where: "`Product.reserve()` moves units from `availableQty` to `reservedQty`, then `confirm()` drains reserved or `release()` returns it." },
      { pattern: "Observer", where: "`Product.checkThreshold()` fires `onLowStock` to each `InventoryObserver`, such as `RestockAlertSystem`." },
      { pattern: "Scheduled TTL sweeper", where: "A `ScheduledExecutorService` runs `cleanExpiredReservations()` so checkout stays free of cleanup work." },
    ],
    keyIdea: "Split stock into `availableQty` and `reservedQty` under one lock so a hold is reversible. The decrement and threshold check are atomic, so two buyers cannot both win the last unit, and a TTL sweeper reclaims abandoned holds.",
    hazard: "Overselling the last unit. `Product.reserve()` checks and moves the count inside the per-product `ReentrantLock`. Expiry racing confirm is settled by `ConcurrentHashMap.remove()` on the reservation, so a hold is never sold and released.",
    extensions: [
      "Add a `cancelReservation()` that calls `Product.release()` at once on checkout failure instead of waiting for the TTL.",
      "Fire `onLowStock` only when stock crosses the threshold, so alerts do not repeat on every reserve below it.",
      "Replace the fixed-interval scan with a `DelayQueue` ordered by `expiryTime`, so reclaim wakes only when a hold is due.",
    ],
  },
  title: "Inventory Management",
  order: 24,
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
              <li><strong>Two-Phase Inventory Lock</strong>: Implement soft stock reservations (RESERVE) that roll back if checkout fails or expires (TTL).</li>
              <li><strong>Zero Overselling</strong>: Guarantee thread safety during high volume concurrent purchases.</li>
              <li><strong>Automated TTL Cleanup</strong>: Free up expired reservations asynchronously using highly efficient background workers.</li>
              <li><strong>Stock Shortage Notifications (Observer Pattern)</strong>: Watch threshold limits and trigger low-stock alerts to observers.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Complex Shipping logistics API</strong>: Excludes tracking warehouse labels, shipping containers, or coordinate tracking.</li>
              <li><strong>No Automatic Purchase Order (PO) Builder</strong>: System design handles item counts; does not write real-world legal purchase contracts.</li>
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
          <p>The service owns the product catalogue and a reservation ledger and runs a background sweeper that returns expired holds to stock. Each product splits its count into available and reserved buckets under its own lock and notifies observers when it crosses the low-stock threshold. Every field and method mirrors the code blueprint.</p>
          <AsciiDiagram diagram={`
Inventory Management  ·  UML Class Diagram
========================================================================================================

          ┌───────────────────────────────────────────────────┐
          │                 InventoryService                  │
          ├───────────────────────────────────────────────────┤
          │ - products: Map<String, Product>                  │
          │ - reservations: Map<String, Reservation>          │
          │ - scheduler: ScheduledExecutorService             │
          ├───────────────────────────────────────────────────┤
          │ + reserveStock(resId, prodId, qty, ttl): boolean  │
          │ + confirmPurchase(resId): boolean                 │
          │ - cleanExpiredReservations(): void  «sweeper»     │
          └─────────────────────────┬─────────────────────────┘
                                    │
               ┌────────────────────┴─────────────────────┐
               │ tracks (TTL)                             │ controls
               ▼                                          ▼
  ┌──────────────────────────┐     ┌──────────────────────────────────────────────┐             ┌─────────────────────────────────────┐
  │       Reservation        │     │                   Product                    │             │             «interface»             │
  ├──────────────────────────┤     ├──────────────────────────────────────────────┤             │          InventoryObserver          │
  │ - id, productId: String  │     │ - id, name: String                           │  notifies   ├─────────────────────────────────────┤
  │ - quantity: int          │     │ - availableQty: int                          │────────────▶│ + onLowStock(productId, qty): void  │
  │ - expiryTime: long       │     │ - reservedQty: int                           │             └──────────────────△──────────────────┘
  ├──────────────────────────┤     │ - lowStockThreshold: int                     │                                ┊
  │ + isExpired(): boolean   │     │ - observers: List<InventoryObserver>         │                     implements ┊
  └──────────────────────────┘     │ - lock: ReentrantLock                        │                   ┌────────────┴────────────┐
                                   ├──────────────────────────────────────────────┤                   │   RestockAlertSystem    │
                                   │ + reserve(qty): boolean  «AHA atomic split»  │                   ├─────────────────────────┤
                                   │ + confirm(qty): void                         │                   │ + onLowStock(..): void  │
                                   │ + release(qty): void                         │                   └─────────────────────────┘
                                   │ - checkThreshold(): void                     │
                                   └──────────────────────────────────────────────┘

                          ·· Product fires onLowStock to its InventoryObserver list

  AHA: split stock into available + reserved under ONE lock. Decrement + threshold check
  are atomic, so two buyers can't both win the last unit. TTL sweeper reclaims abandoned holds.

  Legend:   ◆── owns    ──▶ tracks    △── implements interface    ·· fires events
`} />
          <ul>
            <li><strong>Split stock counters</strong>: <code>Product</code> tracks available and reserved separately, which is what makes a soft hold reversible without losing units.</li>
            <li><strong>TTL ledger</strong>: each <code>Reservation</code> carries an expiry, so the scheduled sweep can reclaim abandoned carts automatically.</li>
            <li><strong>Threshold observers</strong>: a product fires <code>onLowStock</code> to its <code>InventoryObserver</code> list, decoupling restock alerts from the reservation path.</li>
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
            <li><strong>Two-Phase Commit Pattern (Soft hold)</strong>:
              Decoupling reservations from concrete purchases satisfies data validation flows (SRP), ensuring items are not sold to multiple concurrent checkout threads.
            </li>
            <li><strong>Observer Pattern (Stock Alerting)</strong>:
              Attaching observers to monitor stock boundaries decouples messaging triggers from the core checkout pathways.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Two-Phase Reservation with TTL Reclaim",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>The central problem is overselling: during a flash sale thousands of carts race for the last few units. A two-phase reservation with a time-to-live solves both the race and the abandoned-cart leak.</p>
          <h3>Phase One: Soft Hold</h3>
          <ol>
            <li>Under the product lock, check that available stock covers the request. If it does, move the quantity from available into reserved in the same critical section.</li>
            <li>Record a reservation stamped with an expiry time so the hold is never permanent.</li>
          </ol>
          <p>The aha moment is splitting stock into available and reserved counters. The decrement and the threshold check happen atomically under one lock, so two concurrent buyers can never both pass the availability test for the same last unit. That single invariant is what guarantees zero overselling.</p>
          <h3>Phase Two: Confirm or Reclaim</h3>
          <p>A successful checkout simply drains the reserved count, finalising the sale. If the shopper never confirms, a background sweeper periodically scans reservations, and for any that have passed their expiry it returns the quantity from reserved back to available and deletes the hold. This lazy, timer-driven reclaim means a crashed or abandoned checkout cannot strand inventory forever, and it keeps the hot checkout path free of cleanup work.</p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Checkout & Hold Lifecycle</h3>
          <ol>
            <li>Rider initiates checkout: <code>reserveStock(resId, productId, qty, ttlMs)</code>.</li>
            <li>Fetch product, evaluate inventory availability:
              <ol type="a">
                <li>If available quantity {">="} requested quantity, decrement available stock and increment reserved stock.</li>
                <li>Write new <code>Reservation</code> entry mapping the expiry time.</li>
              </ol>
            </li>
            <li>If user completes checkout: <code>confirmPurchase(resId)</code>.
              <ol type="a">
                <li>Deduct count from reserved stock balance. Remove reservation from register map.</li>
              </ol>
            </li>
            <li>If user fails to checkout, background loop detects expiry:
              <ol type="a">
                <li>Remove reservation, add quantity back to available stock pool.</li>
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
            Flash sales can route thousands of concurrent requests to purchase the same inventory items:
          </p>
          <ul>
            <li><strong>Fine-Grained synchronized Monitors</strong>: Lock individual <code>Product</code> instances rather than global maps to limit thread bottlenecks.</li>
            <li><strong>Thread-Safe Map Registries</strong>: Keep reservation lookups safe inside robust <code>ConcurrentHashMap</code> structures.</li>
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
          <p>Practical reference implementations showing two-phase reservations, TTL reclaim, and low-stock observers in Java, TypeScript, and Python.</p>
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
          <p>Inventory management is a scarce-resource reservation problem with TTL cleanup, so it connects to booking, expiry, and alerting designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/06-movie-booking-bms" className="content-internal-link">Movie Ticket Booking (BookMyShow)</Link> uses the same soft-hold reservation with expiry for seats.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/16-hotel-booking" className="content-internal-link">Hotel Booking System</Link> reserves scarce rooms across a window with the same anti-double-booking guard.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/32-job-scheduler" className="content-internal-link">Job Scheduler</Link> shares the background-sweeper pattern for time-triggered work.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> broadcasts low-stock alerts to subscribers.</li>
          </ul>
        </div>
      ),
    },
  ],
};
