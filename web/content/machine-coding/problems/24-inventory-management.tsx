import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Inventory Management";
export const summary = "Design a highly concurrent inventory management system for e-commerce platforms featuring two-phase stock reservations with TTL expirations, and Observer-driven low-stock threshold alerts.";
export const category = "Commerce";
export const difficulty = 4;
export const keyFocus = "Soft Reservation Holds, TTL Cleanup, Observer Pattern, Thread-Safe Inventory Decrements";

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
        boolean lowStock = false;
        int remaining = 0;
        lock.lock();
        try {
            if (availableQty < qty) {
                return false;
            }
            availableQty -= qty;
            reservedQty += qty;
            // Decide inside the lock whether an alert is due, but publish it only after unlocking
            remaining = availableQty;
            lowStock = remaining <= lowStockThreshold;
        } finally {
            lock.unlock();
        }
        if (lowStock) {
            notifyLowStock(remaining);
        }
        return true;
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

    private void notifyLowStock(int remaining) {
        for (InventoryObserver obs : observers) {
            obs.onLowStock(id, remaining);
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
        if (res == null) return false;
        Product p = products.get(res.getProductId());
        if (p == null) return false;
        if (res.isExpired()) {
            // Late confirm: this call owns the removed entry, so it must give the held units back.
            p.release(res.getQuantity());
            System.out.println("[Service] Late confirm rejected, released Reservation: " + reservationId);
            return false;
        }
        p.confirm(res.getQuantity());
        System.out.println("[Service] Purchase confirmed for Reservation: " + reservationId);
        return true;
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

        // A late confirm releases the held unit instead of stranding it in reservedQty.
        service.reserveStock("RES-103", "PROD-01", 1, -1);
        System.out.println("Late confirm RES-103: " + (service.confirmPurchase("RES-103") ? "CONFIRMED" : "REJECTED")
                + ", available: " + laptop.getAvailableQty());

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
    if (this.availableQty < qty) {
      return false;
    }
    this.availableQty -= qty;
    this.reservedQty += qty;
    // Decide first whether an alert is due, then publish it once the stock update is finished
    const remaining = this.availableQty;
    const lowStock = remaining <= this.lowStockThreshold;
    if (lowStock) {
      this.notifyLowStock(remaining);
    }
    return true;
  }

  public confirm(qty: number): void {
    this.reservedQty = Math.max(0, this.reservedQty - qty);
  }

  public release(qty: number): void {
    this.reservedQty = Math.max(0, this.reservedQty - qty);
    this.availableQty += qty;
  }

  private notifyLowStock(remaining: number): void {
    this.observers.forEach((obs) => obs.onLowStock(this.id, remaining));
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
    if (!res) return false;
    const p = this.products.get(res.productId);
    if (!p) return false;
    this.reservations.delete(reservationId);
    if (res.isExpired()) {
      // Late confirm: give the held units back at once instead of waiting for the sweeper.
      p.release(res.quantity);
      console.log(\`[Service] Late confirm rejected, released reservation \${reservationId}\`);
      return false;
    }
    p.confirm(res.quantity);
    return true;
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

  // A late confirm releases the held unit instead of stranding it in reservedQty.
  service.reserveStock("RES-2", "PHONE-01", 1, -1);
  console.log("Late confirm RES-2: " + (service.confirmPurchase("RES-2") ? "CONFIRMED" : "REJECTED") + ", available: " + phone.availableQty);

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
            if self.available_qty < qty:
                return False
            self.available_qty -= qty
            self.reserved_qty += qty
            # Decide inside the lock whether an alert is due, but publish it only after unlocking
            remaining = self.available_qty
            low_stock = remaining <= self.threshold
        if low_stock:
            self._notify_low_stock(remaining)
        return True

    def confirm(self, qty: int):
        with self._lock:
            self.reserved_qty = max(0, self.reserved_qty - qty)

    def release(self, qty: int):
        with self._lock:
            self.reserved_qty = max(0, self.reserved_qty - qty)
            self.available_qty += qty

    def _notify_low_stock(self, remaining: int):
        for obs in self.observers:
            obs.on_low_stock(self.id, remaining)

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
            if not res:
                return False
            p = self.products.get(res.product_id)
            if not p:
                return False
            del self.reservations[res_id]
            if res.is_expired():
                # Late confirm: give the held units back at once instead of waiting for the sweeper.
                p.release(res.quantity)
                print(f"[Service] Late confirm rejected, released Reservation: {res_id}")
                return False
            p.confirm(res.quantity)
            return True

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

    # A late confirm releases the held unit instead of stranding it in reservedQty.
    service.reserve_stock("RES-103", "PROD-01", 1, -1)
    late = service.confirm_purchase("RES-103")
    print(f"Late confirm RES-103: {'CONFIRMED' if late else 'REJECTED'}, available: {laptop.available_qty}")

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
      { pattern: "Observer", where: "`Product.reserve()` fires `onLowStock` to each `InventoryObserver`, such as `RestockAlertSystem`, after it releases the lock." },
      { pattern: "Scheduled TTL sweeper", where: "A `ScheduledExecutorService` runs `cleanExpiredReservations()` so checkout stays free of cleanup work." },
    ],
    keyIdea: "Split stock into `availableQty` and `reservedQty` under one lock so a hold is reversible. The decrement and threshold check are atomic, so two buyers cannot both win the last unit, and a TTL sweeper reclaims abandoned holds.",
    hazard: "Overselling the last unit. `Product.reserve()` checks and moves the count under the per-product `ReentrantLock`, then notifies observers after unlocking so none can stall buyers. `ConcurrentHashMap.remove()` settles expiry versus confirm.",
    extensions: [
      "Add a `cancelReservation()` that calls `Product.release()` at once on checkout failure instead of waiting for the TTL.",
      "Fire `onLowStock` only when stock crosses the threshold, so alerts do not repeat on every reserve below it.",
      "Replace the fixed-interval scan with a `DelayQueue` ordered by `expiryTime`, so reclaim wakes only when a hold is due.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Why does Product.reserve notify observers after unlocking and not inside the lock?",
        answer: "Inside the lock, a slow RestockAlertSystem would hold the ReentrantLock and stall every buyer of that product. So reserve decides lowStock and remaining under the lock, then calls notifyLowStock after unlock. The cost is that alerts can arrive out of order, and the remaining value may already be stale when the observer reads it. An observer that throws also propagates to the buyer after the stock has been moved, so wrap each call in a try catch.",
        level: "senior",
      },
      {
        question: "Alerts fire on every reserve below the threshold. How do you alert once per crossing?",
        answer: "In Product.reserve, capture availableQty before the decrement under the lock, and set lowStock only when the old value was above lowStockThreshold and the new value is at or below it. That keeps the check atomic with the decrement. Re-arm the alert in restock and release when the quantity climbs back above the threshold. Without the re-arm step, a product that recovers and falls again would never alert a second time.",
        level: "senior",
      },
      {
        question: "Confirm and the TTL sweeper race on the same reservation. Who wins?",
        answer: "Both call ConcurrentHashMap.remove, and only one gets a non null result. If the sweeper wins, it calls Product.release and confirmPurchase returns false. If confirm wins and the hold is still valid, Product.confirm drains reservedQty and the sweeper skips it. confirmPurchase also removes the entry first. If it then sees isExpired is true, it calls Product.release before returning false, so the units are not stranded in reservedQty. Whoever removes the entry owns the release, so units are never released twice.",
        level: "staff",
      },
      {
        question: "How do you test expiry without Thread.sleep?",
        answer: "Reservation computes isExpired from System.currentTimeMillis, and the sweeper is scheduled on a real ScheduledExecutorService. Inject a Clock into Reservation and make cleanExpiredReservations callable directly from the test. Then reserve with a ttl, advance the fake clock past it, call the cleanup, and assert getAvailableQty is back to the original value. Also test confirm after expiry and assert the units return to availableQty, since that path once left them stuck in reservedQty.",
        level: "senior",
      },
      {
        question: "Many threads reserve the same hot product. What is the ceiling and what do you change?",
        answer: "Every reserve and release on a product serializes on its single ReentrantLock, so throughput for one hot product is bounded by that critical section, which is short because observers run outside it. Different products never contend. If one product is truly hot, shard its stock into several buckets and reserve from a random one, accepting that the last few units may be stranded in other buckets and that the low stock check becomes approximate.",
        level: "staff",
      },
      {
        question: "reserveStock does two steps. What if the process dies between them or put fails?",
        answer: "InventoryService.reserveStock first calls Product.reserve, then reservations.put. The sweeper only sees the map, so a crash or exception between those two lines leaves units in reservedQty with no Reservation to expire them. Within one process the window is tiny. To close it, put the Reservation first and roll back on failure, or persist both in one transaction when stock moves to a database with a TTL column.",
        level: "staff",
      },
      {
        question: "Why scan with a fixed interval and not a DelayQueue?",
        answer: "The scheduleAtFixedRate sweep every 100 ms walks all reservations, which is O(R) per tick even when nothing is due, and an expired hold can sit up to one interval after its expiryTime. A DelayQueue ordered by expiryTime wakes only when the head is due, so the work is proportional to expirations. The cost is that confirm must also remove the entry from the queue, which is O(n), so keep the map as the source of truth.",
        level: "senior",
      },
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
                                   │ - notifyLowStock(qty): void                  │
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
            <li><strong>Two-Phase Reservation (Soft Hold)</strong>:
              Reserving first and confirming or releasing later keeps a held unit out of the available count, so it cannot be sold to a second checkout thread. This is a soft hold with a time to live and not the distributed two-phase commit protocol.
            </li>
            <li><strong>Observer Pattern (Stock Alerting)</strong>:
              Attaching observers to monitor stock boundaries decouples messaging triggers from the core checkout pathways. <code>reserve()</code> decides inside its lock whether the new quantity is at or below the threshold and calls the observers only after the lock is released.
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
          <p>A successful checkout simply drains the reserved count, finalising the sale. If the shopper never confirms, a background sweeper periodically scans reservations, and for any that have passed their expiry it returns the quantity from reserved back to available and deletes the hold. This lazy, timer-driven reclaim means a crashed or abandoned checkout cannot strand inventory forever, and it keeps the hot checkout path free of cleanup work. A confirm that arrives after the expiry is handled the same way: it releases the held units itself and reports failure.</p>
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
            <li><strong>Fine-Grained Per-Product Locks</strong>: Each <code>Product</code> has its own lock, a <code>ReentrantLock</code> in Java and a plain <code>Lock</code> in Python, so buyers of different items never contend and no global map lock is needed.</li>
            <li><strong>Thread-Safe Map Registries</strong>: Keep reservation lookups safe inside robust <code>ConcurrentHashMap</code> structures. In Java, removing a reservation is the single step that decides whether confirm or the expiry sweeper owns it.</li>
            <li><strong>Observers Run Outside the Lock</strong>: <code>reserve()</code> decides inside the critical section whether an alert is due and calls the observers only after unlocking. A slow observer therefore cannot stall other buyers of that product, and an observer that calls back into the inventory cannot self-deadlock on the non-reentrant Python lock or build the nested locks that the <Link prefetch={false} href="/machine-coding/design-patterns/deadlockavoidance" className="content-internal-link">Deadlock Prevention and Lock Ordering</Link> page warns about. Apart from that, each Java service call takes one product lock at a time. In Python, <code>confirm_purchase</code> and the sweeper take the service lock and then a product lock, and no code path takes them in the opposite order. The TypeScript blueprint takes no lock because it is single threaded.</li>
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
