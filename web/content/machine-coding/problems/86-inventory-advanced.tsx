"use client";

import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React, { useState, useMemo } from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Inventory Management (Advanced)";
export const summary = "Design an advanced inventory system supporting distributed stock across multiple warehouses, overbooking with configurable buffer, global vs local allocation, and real-time low-stock alerts.";
export const category = "Commerce";
export const difficulty = 4;
export const keyFocus = "Overbooking, Global State";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

enum StockStatus {
    AVAILABLE,
    RESERVED,
    DAMAGED
}

class SKUStock {
    private final String sku;
    private final AtomicInteger physicalQty = new AtomicInteger(0);
    private final AtomicInteger reservedQty = new AtomicInteger(0);
    private final AtomicInteger damagedQty = new AtomicInteger(0);

    public SKUStock(String sku, int physicalQty) {
        this.sku = sku;
        this.physicalQty.set(physicalQty);
    }

    public String getSku() { return sku; }
    
    public int getPhysicalQty() { return physicalQty.get(); }
    public int getReservedQty() { return reservedQty.get(); }
    public int getDamagedQty() { return damagedQty.get(); }

    public void setPhysicalQty(int qty) { this.physicalQty.set(qty); }
    public void addDamaged(int qty) {
        // Physical keeps counting damaged units, and availability subtracts them once.
        this.damagedQty.addAndGet(qty);
    }

    public int getEffectiveAvailable(double overbookingBufferPercent) {
        int physical = physicalQty.get();
        int reserved = reservedQty.get();
        int damaged = damagedQty.get();
        int buffer = (int) Math.floor(physical * overbookingBufferPercent);
        // Clamp the whole total, so reservations past physical never reopen the buffer.
        return Math.max(0, physical + buffer - reserved - damaged);
    }

    public boolean reserve(int qty, double overbookingBufferPercent) {
        while (true) {
            int currentReserved = reservedQty.get();
            int currentPhysical = physicalQty.get();
            int currentDamaged = damagedQty.get();
            
            int buffer = (int) Math.floor(currentPhysical * overbookingBufferPercent);
            int effectiveAvailable = Math.max(0, currentPhysical + buffer - currentReserved - currentDamaged);

            if (qty > effectiveAvailable) {
                return false;
            }

            if (reservedQty.compareAndSet(currentReserved, currentReserved + qty)) {
                return true;
            }
        }
    }

    public void release(int qty) {
        reservedQty.addAndGet(-qty);
    }

    public void ship(int qty) {
        physicalQty.addAndGet(-qty);
        reservedQty.addAndGet(-qty);
    }
}

class Warehouse {
    private final String id;
    private final String name;
    private final String location; // "latitude,longitude"
    private volatile boolean isOperational = true;
    private final Map<String, SKUStock> inventory = new ConcurrentHashMap<>();

    public Warehouse(String id, String name, String location) {
        this.id = id;
        this.name = name;
        this.location = location;
    }

    public String getId() { return id; }
    public String getName() { return name; }
    public String getLocation() { return location; }
    
    public boolean isOperational() { return isOperational; }
    public void setOperational(boolean operational) { this.isOperational = operational; }

    public SKUStock getOrCreateStock(String sku, int initialQty) {
        return inventory.computeIfAbsent(sku, s -> new SKUStock(s, initialQty));
    }

    public Map<String, SKUStock> getInventory() { return inventory; }
}

class AllocationSegment {
    private final String warehouseId;
    private final int allocatedQty;

    public AllocationSegment(String warehouseId, int allocatedQty) {
        this.warehouseId = warehouseId;
        this.allocatedQty = allocatedQty;
    }

    public String getWarehouseId() { return warehouseId; }
    public int getAllocatedQty() { return allocatedQty; }
}

class AllocationResult {
    private final boolean success;
    private final List<AllocationSegment> segments;
    private final String message;

    public AllocationResult(boolean success, List<AllocationSegment> segments, String message) {
        this.success = success;
        this.segments = segments;
        this.message = message;
    }

    public boolean isSuccess() { return success; }
    public List<AllocationSegment> getSegments() { return segments; }
    public String getMessage() { return message; }
}

interface StockAlertListener {
    void onLowStock(String sku, int totalAvailable, int threshold);
}

class InventoryManager {
    private final List<Warehouse> warehouses = new CopyOnWriteArrayList<>();
    private final Map<String, Integer> stockThresholds = new ConcurrentHashMap<>();
    private final List<StockAlertListener> listeners = new CopyOnWriteArrayList<>();
    private volatile double globalOverbookingBufferPercent = 0.0;

    public void addWarehouse(Warehouse warehouse) {
        warehouses.add(warehouse);
    }

    public void registerListener(StockAlertListener listener) {
        listeners.add(listener);
    }

    public void setThreshold(String sku, int threshold) {
        stockThresholds.put(sku, threshold);
    }

    public void setOverbookingBuffer(double percent) {
        this.globalOverbookingBufferPercent = percent;
    }

    public int getGlobalStock(String sku) {
        int total = 0;
        for (Warehouse wh : warehouses) {
            if (wh.isOperational()) {
                SKUStock stock = wh.getInventory().get(sku);
                if (stock != null) {
                    total += Math.max(0, stock.getPhysicalQty() - stock.getReservedQty() - stock.getDamagedQty());
                }
            }
        }
        return total;
    }

    public AllocationResult allocate(String sku, int qty, String destinationLocation) {
        List<Warehouse> operationalWarehouses = new ArrayList<>();
        for (Warehouse wh : warehouses) {
            if (wh.isOperational() && wh.getInventory().containsKey(sku)) {
                operationalWarehouses.add(wh);
            }
        }

        operationalWarehouses.sort(Comparator.comparingDouble(wh -> calculateDistance(wh.getLocation(), destinationLocation)));

        List<AllocationSegment> segments = new ArrayList<>();
        int remainingQty = qty;

        List<SKUStock> lockedStocks = new ArrayList<>();
        List<Integer> lockedQuantities = new ArrayList<>();

        for (Warehouse wh : operationalWarehouses) {
            if (remainingQty <= 0) break;
            SKUStock stock = wh.getInventory().get(sku);
            if (stock == null) continue;

            int available = stock.getEffectiveAvailable(globalOverbookingBufferPercent);
            if (available > 0) {
                int toAllocate = Math.min(remainingQty, available);
                boolean reserved = stock.reserve(toAllocate, globalOverbookingBufferPercent);
                if (reserved) {
                    segments.add(new AllocationSegment(wh.getId(), toAllocate));
                    lockedStocks.add(stock);
                    lockedQuantities.add(toAllocate);
                    remainingQty -= toAllocate;
                }
            }
        }

        if (remainingQty > 0) {
            for (int i = 0; i < lockedStocks.size(); i++) {
                lockedStocks.get(i).release(lockedQuantities.get(i));
            }
            return new AllocationResult(false, Collections.emptyList(), "Insufficient aggregate inventory (including overbooking buffers).");
        }

        checkAlerts(sku);
        return new AllocationResult(true, segments, "Allocation successful.");
    }

    private double calculateDistance(String locA, String locB) {
        try {
            String[] partsA = locA.split(",");
            String[] partsB = locB.split(",");
            double x1 = Double.parseDouble(partsA[0]);
            double y1 = Double.parseDouble(partsA[1]);
            double x2 = Double.parseDouble(partsB[0]);
            double y2 = Double.parseDouble(partsB[1]);
            return Math.sqrt(Math.pow(x1 - x2, 2) + Math.pow(y1 - y2, 2)); // Euclidean delta on coordinates
        } catch (Exception e) {
            return Math.abs(locA.hashCode() - locB.hashCode()) % 100;
        }
    }

    private void checkAlerts(String sku) {
        int totalAvailable = getGlobalStock(sku);
        Integer threshold = stockThresholds.get(sku);
        if (threshold != null && totalAvailable < threshold) {
            for (StockAlertListener listener : listeners) {
                listener.onLowStock(sku, totalAvailable, threshold);
            }
        }
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== JAVA ADVANCED INVENTORY MANAGEMENT SIMULATION ===");
        InventoryManager manager = new InventoryManager();
        manager.setOverbookingBuffer(0.20); // 20% overbooking buffer
        manager.setThreshold("IPHONE-15", 8);

        manager.registerListener((sku, totalAvailable, threshold) -> {
            System.out.println("⚠️ LOW STOCK ALERT: SKU " + sku + " is at " + totalAvailable + " (Threshold: " + threshold + ")");
        });

        Warehouse sea = new Warehouse("SEA", "Seattle Hub", "47.6062,-122.3321");
        Warehouse nyc = new Warehouse("NYC", "New York Hub", "40.7128,-74.0060");
        
        sea.getOrCreateStock("IPHONE-15", 10);
        nyc.getOrCreateStock("IPHONE-15", 5);

        manager.addWarehouse(sea);
        manager.addWarehouse(nyc);

        System.out.println("Global available stock before allocation: " + manager.getGlobalStock("IPHONE-15"));

        // Allocation near LAX
        System.out.println("\\nAllocating 12 units of IPHONE-15 near LAX...");
        AllocationResult result = manager.allocate("IPHONE-15", 12, "34.0522,-118.2437");
        
        System.out.println("Allocation result: " + result.getMessage() + " (Success: " + result.isSuccess() + ")");
        for (AllocationSegment segment : result.getSegments()) {
            System.out.println(" - Allocated " + segment.getAllocatedQty() + " from warehouse: " + segment.getWarehouseId());
        }

        System.out.println("\\nGlobal available stock after allocation: " + manager.getGlobalStock("IPHONE-15"));

        SKUStock probe = new SKUStock("PROBE", 10);
        probe.addDamaged(2);
        System.out.println("Effective after 2 damaged, no buffer: " + probe.getEffectiveAvailable(0.0));
        System.out.println("Reserve 10 with 20% buffer: " + probe.reserve(10, 0.20));
        System.out.println("Reserve 1 more past the buffer: " + probe.reserve(1, 0.20));
        System.out.println("=== END OF JAVA SIMULATION ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export class SKUStock {
  public physicalQty: number;
  public reservedQty: number = 0;
  public damagedQty: number = 0;

  constructor(public sku: string, initialPhysical: number) {
    this.physicalQty = initialPhysical;
  }

  public getEffectiveAvailable(overbookingBufferPercent: number): number {
    const buffer = Math.floor(this.physicalQty * overbookingBufferPercent);
    // Clamp the whole total, so reservations past physical never reopen the buffer.
    return Math.max(0, this.physicalQty + buffer - this.reservedQty - this.damagedQty);
  }

  public addDamaged(qty: number): void {
    // Physical keeps counting damaged units, and availability subtracts them once.
    this.damagedQty += qty;
  }

  public reserve(qty: number, overbookingBufferPercent: number): boolean {
    const effectiveAvailable = this.getEffectiveAvailable(overbookingBufferPercent);
    if (qty > effectiveAvailable) {
      return false;
    }
    this.reservedQty += qty;
    return true;
  }

  public release(qty: number): void {
    this.reservedQty = Math.max(0, this.reservedQty - qty);
  }

  public ship(qty: number): void {
    this.physicalQty = Math.max(0, this.physicalQty - qty);
    this.reservedQty = Math.max(0, this.reservedQty - qty);
  }
}

export class Warehouse {
  public inventory = new Map<string, SKUStock>();
  public isOperational: boolean = true;

  constructor(
    public id: string,
    public name: string,
    public location: string
  ) {}

  public getOrCreateStock(sku: string, initialQty: number): SKUStock {
    if (!this.inventory.has(sku)) {
      this.inventory.set(sku, new SKUStock(sku, initialQty));
    }
    return this.inventory.get(sku)!;
  }
}

export interface AllocationSegment {
  warehouseId: string;
  allocatedQty: number;
}

export interface AllocationResult {
  success: boolean;
  segments: AllocationSegment[];
  message: string;
}

export type StockAlertCallback = (sku: string, totalAvailable: number, threshold: number) => void;

export class InventoryManager {
  private warehouses: Warehouse[] = [];
  private stockThresholds = new Map<string, number>();
  private alertListeners: StockAlertCallback[] = [];
  private globalOverbookingBufferPercent: number = 0.0;

  public addWarehouse(warehouse: Warehouse): void {
    this.warehouses.push(warehouse);
  }

  public registerListener(callback: StockAlertCallback): void {
    this.alertListeners.push(callback);
  }

  public setThreshold(sku: string, threshold: number): void {
    this.stockThresholds.set(sku, threshold);
  }

  public setOverbookingBuffer(percent: number): void {
    this.globalOverbookingBufferPercent = percent;
  }

  public getGlobalStock(sku: string): number {
    let total = 0;
    for (const wh of this.warehouses) {
      if (wh.isOperational) {
        const stock = wh.inventory.get(sku);
        if (stock) {
          total += Math.max(0, stock.physicalQty - stock.reservedQty - stock.damagedQty);
        }
      }
    }
    return total;
  }

  public allocate(sku: string, qty: number, destinationLocation: string): AllocationResult {
    const activeWarehouses = this.warehouses.filter(
      wh => wh.isOperational && wh.inventory.has(sku)
    );

    activeWarehouses.sort((a, b) => {
      const distA = this.calculateDistance(a.location, destinationLocation);
      const distB = this.calculateDistance(b.location, destinationLocation);
      return distA - distB;
    });

    const segments: AllocationSegment[] = [];
    let remainingQty = qty;

    const lockedCarts: Array<{ stock: SKUStock; reservedQty: number }> = [];

    for (const wh of activeWarehouses) {
      if (remainingQty <= 0) break;
      const stock = wh.inventory.get(sku)!;
      const available = stock.getEffectiveAvailable(this.globalOverbookingBufferPercent);

      if (available > 0) {
        const toAllocate = Math.min(remainingQty, available);
        const success = stock.reserve(toAllocate, this.globalOverbookingBufferPercent);
        if (success) {
          segments.push({ warehouseId: wh.id, allocatedQty: toAllocate });
          lockedCarts.push({ stock, reservedQty: toAllocate });
          remainingQty -= toAllocate;
        }
      }
    }

    if (remainingQty > 0) {
      for (const locked of lockedCarts) {
        locked.stock.release(locked.reservedQty);
      }
      return {
        success: false,
        segments: [],
        message: "Insufficient aggregate inventory (including overbooking buffers)."
      };
    }

    this.checkAlerts(sku);

    return {
      success: true,
      segments,
      message: "Allocation successful."
    };
  }

  private calculateDistance(locA: string, locB: string): number {
    try {
      const [latA, lonA] = locA.split(",").map(Number);
      const [latB, lonB] = locB.split(",").map(Number);
      return Math.sqrt(Math.pow(latA - latB, 2) + Math.pow(lonA - lonB, 2));
    } catch {
      return 0;
    }
  }

  private checkAlerts(sku: string): void {
    const total = this.getGlobalStock(sku);
    const threshold = this.stockThresholds.get(sku);
    if (threshold !== undefined && total < threshold) {
      for (const listener of this.alertListeners) {
        listener(sku, total, threshold);
      }
    }
  }
}

// ─── TYPESCRIPT RUNNER / TEST DRIVER ─────────────────────────────────────────
async function runDemo() {
  console.log("=== TS ADVANCED INVENTORY MANAGEMENT DEMO ===");
  const manager = new InventoryManager();
  manager.setOverbookingBuffer(0.20);
  manager.setThreshold("IPHONE-15", 8);

  manager.registerListener((sku, totalAvailable, threshold) => {
    console.log("⚠️ LOW STOCK ALERT: SKU " + sku + " is at " + totalAvailable + " (Threshold: " + threshold + ")");
  });

  const sea = new Warehouse("SEA", "Seattle Hub", "47.6062,-122.3321");
  const nyc = new Warehouse("NYC", "New York Hub", "40.7128,-74.0060");

  sea.getOrCreateStock("IPHONE-15", 10);
  nyc.getOrCreateStock("IPHONE-15", 5);

  manager.addWarehouse(sea);
  manager.addWarehouse(nyc);

  console.log("Global available stock before allocation: " + manager.getGlobalStock("IPHONE-15"));

  console.log("\\nAllocating 12 units of IPHONE-15 near LAX...");
  const result = manager.allocate("IPHONE-15", 12, "34.0522,-118.2437");

  console.log("Allocation result: " + result.message + " (Success: " + result.success + ")");
  result.segments.forEach(segment => {
    console.log(" - Allocated " + segment.allocatedQty + " from warehouse: " + segment.warehouseId);
  });

  console.log("\\nGlobal available stock after allocation: " + manager.getGlobalStock("IPHONE-15"));

  const probe = new SKUStock("PROBE", 10);
  probe.addDamaged(2);
  console.log("Effective after 2 damaged, no buffer: " + probe.getEffectiveAvailable(0.0));
  console.log("Reserve 10 with 20% buffer: " + probe.reserve(10, 0.20));
  console.log("Reserve 1 more past the buffer: " + probe.reserve(1, 0.20));
  console.log("=== END OF TS DEMO ===");
}
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import math
from typing import Dict, List, Tuple, Callable

class SKUStock:
    def __init__(self, sku: str, initial_physical: int):
        self.sku = sku
        self.physical_qty = initial_physical
        self.reserved_qty = 0
        self.damaged_qty = 0

    def get_effective_available(self, overbooking_buffer_percent: float) -> int:
        buffer = math.floor(self.physical_qty * overbooking_buffer_percent)
        # Clamp the whole total, so reservations past physical never reopen the buffer.
        return max(0, self.physical_qty + buffer - self.reserved_qty - self.damaged_qty)

    def add_damaged(self, qty: int) -> None:
        # Physical keeps counting damaged units, and availability subtracts them once.
        self.damaged_qty += qty

    def reserve(self, qty: int, overbooking_buffer_percent: float) -> bool:
        effective_available = self.get_effective_available(overbooking_buffer_percent)
        if qty > effective_available:
            return False
        self.reserved_qty += qty
        return True

    def release(self, qty: int) -> None:
        self.reserved_qty = max(0, self.reserved_qty - qty)

    def ship(self, qty: int) -> None:
        self.physical_qty = max(0, self.physical_qty - qty)
        self.reserved_qty = max(0, self.reserved_qty - qty)


class Warehouse:
    def __init__(self, wh_id: str, name: str, location: str):
        self.id = wh_id
        self.name = name
        self.location = location
        self.is_operational = True
        self.inventory: Dict[str, SKUStock] = {}

    def get_or_create_stock(self, sku: str, initial_qty: int) -> SKUStock:
        if sku not in self.inventory:
            self.inventory[sku] = SKUStock(sku, initial_qty)
        return self.inventory[sku]


class InventoryManager:
    def __init__(self):
        self.warehouses: List[Warehouse] = []
        self.stock_thresholds: Dict[str, int] = {}
        self.alert_listeners: List[Callable[[str, int, int], None]] = []
        self.global_overbooking_buffer_percent = 0.0

    def add_warehouse(self, warehouse: Warehouse) -> None:
        self.warehouses.append(warehouse)

    def register_listener(self, callback: Callable[[str, int, int], None]) -> None:
        self.alert_listeners.append(callback)

    def set_threshold(self, sku: str, threshold: int) -> None:
        self.stock_thresholds[sku] = threshold

    def set_overbooking_buffer(self, percent: float) -> None:
        self.global_overbooking_buffer_percent = percent

    def get_global_stock(self, sku: str) -> int:
        total = 0
        for wh in self.warehouses:
            if wh.is_operational:
                stock = wh.inventory.get(sku)
                if stock:
                    total += max(0, stock.physical_qty - stock.reserved_qty - stock.damaged_qty)
        return total

    def allocate(self, sku: str, qty: int, destination_location: str) -> Tuple[bool, List[Dict], str]:
        active_whs = [wh for wh in self.warehouses if wh.is_operational and sku in wh.inventory]
        active_whs.sort(key=lambda wh: self._calculate_distance(wh.location, destination_location))

        segments = []
        remaining_qty = qty
        locked_stocks = []

        for wh in active_whs:
            if remaining_qty <= 0:
                break
            stock = wh.inventory[sku]
            available = stock.get_effective_available(self.global_overbooking_buffer_percent)

            if available > 0:
                to_allocate = min(remaining_qty, available)
                success = stock.reserve(to_allocate, self.global_overbooking_buffer_percent)
                if success:
                    segments.append({"warehouse_id": wh.id, "allocated_qty": to_allocate})
                    locked_stocks.append((stock, to_allocate))
                    remaining_qty -= to_allocate

        if remaining_qty > 0:
            for stock, locked_qty in locked_stocks:
                stock.release(locked_qty)
            return False, [], "Insufficient aggregate inventory (including overbooking buffers)."

        self._check_alerts(sku)
        return True, segments, "Allocation successful."

    def _calculate_distance(self, loc_a: str, loc_b: str) -> float:
        try:
            lat_a, lon_a = map(float, loc_a.split(","))
            lat_b, lon_b = map(float, loc_b.split(","))
            return math.sqrt((lat_a - lat_b) ** 2 + (lon_a - lon_b) ** 2)
        except ValueError:
            return 0.0

    def _check_alerts(self, sku: str) -> None:
        total = self.get_global_stock(sku)
        threshold = self.stock_thresholds.get(sku)
        if threshold is not None and total < threshold:
            for listener in self.alert_listeners:
                listener(sku, total, threshold)

# ─── PYTHON RUNNER / TEST DRIVER ─────────────────────────────────────────────
if __name__ == "__main__":
    print("=== PYTHON ADVANCED INVENTORY MANAGEMENT SIMULATION ===")
    manager = InventoryManager()
    manager.set_overbooking_buffer(0.20)  # 20% overbooking buffer
    manager.set_threshold("IPHONE-15", 8)

    def low_stock_handler(sku: str, total_available: int, threshold: int) -> None:
        print(f"⚠️ LOW STOCK ALERT: SKU {sku} is at {total_available} (Threshold: {threshold})")

    manager.register_listener(low_stock_handler)

    sea = Warehouse("SEA", "Seattle Hub", "47.6062,-122.3321")
    nyc = Warehouse("NYC", "New York Hub", "40.7128,-74.0060")

    sea.get_or_create_stock("IPHONE-15", 10)
    nyc.get_or_create_stock("IPHONE-15", 5)

    manager.add_warehouse(sea)
    manager.add_warehouse(nyc)

    print("Global available stock before allocation: " + str(manager.get_global_stock("IPHONE-15")))

    # Allocation near LAX
    print()
    print("Allocating 12 units of IPHONE-15 near LAX...")
    success, segments, msg = manager.allocate("IPHONE-15", 12, "34.0522,-118.2437")

    print("Allocation result: " + msg + " (Success: " + str(success) + ")")
    for segment in segments:
        print(" - Allocated " + str(segment["allocated_qty"]) + " from warehouse: " + segment["warehouse_id"])

    print()
    print("Global available stock after allocation: " + str(manager.get_global_stock("IPHONE-15")))
    probe = SKUStock("PROBE", 10)
    probe.add_damaged(2)
    print("Effective after 2 damaged, no buffer: " + str(probe.get_effective_available(0.0)))
    print("Reserve 10 with 20% buffer: " + str(probe.reserve(10, 0.20)))
    print("Reserve 1 more past the buffer: " + str(probe.reserve(1, 0.20)))
    print("=== END OF PYTHON SIMULATION ===")
`;

interface SimSKU {
  sku: string;
  physicalQty: number;
  reservedQty: number;
  damagedQty: number;
}

interface SimWarehouse {
  id: string;
  name: string;
  location: string;
  isOperational: boolean;
  inventory: Record<string, SimSKU>;
}

export const content: ProblemContent = {
  slug: "86-inventory-advanced",
  variantOf: { slug: "24-inventory-management", baseTitle: "Inventory Management", relation: "extension", same: "Stock is reserved before it is sold and can be released, and Observer listeners are told when stock drops below a configured threshold.", changes: ["Stock is spread across warehouses, so an order is split nearest-first and rolled back in full if any quantity is left over.", "An overbooking buffer lets effective availability exceed physical stock, which the base never allows.", "Stock is counted as physical, reserved and damaged, and there is no TTL sweeper, so unshipped holds are not reclaimed automatically.", "Low-stock alerts watch the global total across operational warehouses instead of one product's count."] },
  quickCard: {
    kind: "lld",
    entities: [
      "InventoryManager",
      "Warehouse",
      "SKUStock",
      "AllocationResult",
      "AllocationSegment",
      "StockAlertListener",
    ],
    patterns: [
      { pattern: "Two-Phase Commit", where: "`InventoryManager.allocate()` reserves hubs nearest-first, records each locked segment, and releases them all if any quantity is left over." },
      { pattern: "Observer", where: "`StockAlertListener.onLowStock()` fires when global stock for a SKU drops below its configured threshold." },
      { pattern: "Single Responsibility", where: "`Warehouse` and `SKUStock` hold stock while `InventoryManager` alone decides routing." },
    ],
    keyIdea: "Treat a multi-warehouse order as a small two-phase commit. Sort hubs by distance, reserve greedily, remember every locked segment, and roll all of them back on any shortfall. Availability is physical minus reserved minus damaged plus an overbooking buffer.",
    hazard: "Two orders grabbing the last unit. `SKUStock.reserve()` recomputes effective availability and calls `reservedQty.compareAndSet` in a loop, so a lost race retries instead of overselling. A failed split releases every locked segment.",
    extensions: [
      "Make the overbooking buffer per SKU instead of the single `globalOverbookingBufferPercent`.",
      "Expire reservations that never ship with a TTL sweeper that calls `release()`.",
      "Sort hubs by shipping cost or delivery SLA instead of raw coordinate distance.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Make the overbooking buffer per SKU. What changes, and what is the trap?",
        answer: "Replace the single globalOverbookingBufferPercent in InventoryManager with a map from SKU to percent, next to stockThresholds, and pass the looked up value into SKUStock. The SKUStock signatures stay the same because they already take the percent as an argument. The trap is that allocate reads the buffer twice per hub, once in getEffectiveAvailable and once in reserve. If an operator changes it between the two reads, the two checks disagree. Read it once into a local at the top of allocate.",
        level: "senior",
      },
      {
        question: "Two orders want the last unit. Walk through what the CAS loop in reserve does, and what it does not protect.",
        answer: "Both threads read reservedQty, physicalQty and damagedQty, compute effective availability, and call reservedQty.compareAndSet. Only one swap succeeds. The loser loops, rereads the new reserved value, and now fails the qty check. That removes the oversell on reservedQty. What it does not protect is the other two counters, because ship or addDamaged can change physicalQty between the three reads. The loop then decides on a mixed snapshot. The error is small and self corrects on the next read.",
        level: "senior",
      },
      {
        question: "allocate rolls back with release when a split fails. Who can see the intermediate state, and what goes wrong?",
        answer: "There is no lock across hubs, so after allocate reserves from SEA and before it releases on failure, a second order sees those units as reserved. That order can fail with insufficient stock even though the first order will give the units back moments later. It is a false out of stock, never an oversell. Fixes are to pre check the total with getGlobalStock before reserving, which narrows the window, or to retry the second order once. A full fix needs a reservation hold that is not visible until committed.",
        level: "staff",
      },
      {
        question: "After a shipment or a damage report, can reservations still exceed the overbooking buffer?",
        answer: "SKUStock.getEffectiveAvailable and reserve compute physical plus buffer minus reserved minus damaged and clamp only the final total at zero. Once reservations pass the allowance, further reserve calls fail instead of reopening the buffer. addDamaged raises damagedQty only, so damaged units are subtracted once. What remains is that the buffer is a percentage of physicalQty, which still counts damaged units. Ship lowers physicalQty, so the buffer shrinks and reservedQty can sit above the new allowance until holds are released. Base the buffer on sellable units if that matters.",
        level: "staff",
      },
      {
        question: "Add a TTL sweeper for holds that never ship. Why is the current design not enough?",
        answer: "reservedQty is a bare counter, and AllocationResult returns segments to the caller without storing them. A sweeper would not know which hold expired or how much to give back. Add a Reservation record with an id, expiry and its AllocationSegment list, kept in InventoryManager. The sweeper then calls SKUStock.release for each segment. The record must be removed atomically with the release, or a retry could release twice and push reservedQty negative, since release does not check the floor.",
        level: "senior",
      },
      {
        question: "How do you test the rollback and the last unit race deterministically?",
        answer: "For rollback, set the buffer to 0, create SEA with 10 and NYC with 5, call allocate for 20, and assert success is false, segments are empty, and getReservedQty is 0 on both SKUStock objects. For the race, give one warehouse one unit, release 20 threads from a CountDownLatch into allocate for 1, and assert exactly one success and reservedQty of 1. Run it many times, because a single pass can hide a broken loop.",
        level: "senior",
      },
      {
        question: "Stock moves to a database shared by many processes. What survives, and what must change?",
        answer: "The idea of the CAS loop survives as a conditional update on the per warehouse SKU row, which succeeds only if physical plus buffer minus reserved minus damaged covers the quantity. What does not survive is the in memory rollback. A crash after reserving at SEA but before NYC leaves a stuck hold, since there is no transaction across rows. Persist a Reservation with an expiry so the sweeper compensates. Cost is one round trip per hub and a read of the buffer from shared config.",
        level: "staff",
      },
    ],
  },
  title: "Inventory Management (Advanced)",
  order: 86,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & System Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Specifications (In-Scope)</h3>
            <ul>
              <li><strong>Distributed Stock Allocation</strong>: Routes orders to the closest warehouse containing inventory to minimize transit times.</li>
              <li><strong>Two-Phase Atomicity (Locking)</strong>: Ensures splits across multiple locations either succeed in full or roll back completely.</li>
              <li><strong>Overbooking Buffers</strong>: A configurable limit that accepts reservations exceeding real physical stock, configured as a single global percentage.</li>
              <li><strong>Dynamic Real-Time Alerts</strong>: Dispatches low-inventory warnings when combined functional stock levels fall below thresholds.</li>
            </ul>
          </section>
          <section>
            <h3>Out-of-Scope Boundaries</h3>
            <ul>
              <li><strong>Expedited Freight Carriers</strong>: Details on logistics carrier integrations (e.g. FedEx, DHL APIs) are decoupled.</li>
              <li><strong>Multi-Currency Purchase Orders</strong>: Excludes direct supplier pricing and invoices.</li>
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
          <p>The inventory manager coordinates many warehouses, each holding per-SKU atomic counters, and runs a two-phase allocation that returns a result split into per-warehouse segments while notifying alert listeners. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Inventory Management (Advanced)  ·  UML Class Diagram
============================================================================================================================

                                  ┌───────────────────────────────────────────────────────────────┐
                                  │                       InventoryManager                        │
                                  ├───────────────────────────────────────────────────────────────┤
                                  │ - warehouses: List<Warehouse>                                 │
                                  │ - stockThresholds: Map<String, Integer>                       │
                                  │ - listeners: List<StockAlertListener>                         │
                                  │ - globalOverbookingBufferPercent: double                      │
                                  ├───────────────────────────────────────────────────────────────┤
                                  │ + allocate(sku, qty, destination)  «AHA 2-phase + proximity»  │
                                  │ + getGlobalStock(sku)  checkAlerts(sku)                       │
                                  └───────────────────────────────┬───────────────────────────────┘
                                                                  │
                     ┌────────────────────────────────────────────┼────────────────────────────────────────────┐
                     │ routes across                              │ returns                                    │ notifies
                     ▼                                            ▼                                            ▼
  ┌─────────────────────────────────────┐     ┌──────────────────────────────────────┐     ┌──────────────────────────────────────┐
  │              Warehouse              │     │           AllocationResult           │     │             «interface»              │
  ├─────────────────────────────────────┤     ├──────────────────────────────────────┤     │          StockAlertListener          │
  │ - id, name, location: String        │     │ - success: boolean                   │     ├──────────────────────────────────────┤
  │ - isOperational: boolean            │     │ - segments: List<AllocationSegment>  │     │ + onLowStock(sku, total, threshold)  │
  │ - inventory: Map<String, SKUStock>  │     │ - message: String                    │     └──────────────────────────────────────┘
  ├─────────────────────────────────────┤     └───────────────────┬──────────────────┘
  │ + getOrCreateStock(sku, qty)        │                         │
  └──────────────────┬──────────────────┘                         │ split into segments
                     │ stores per-SKU atomics                     ▼
                     │                                    ┌────────────────────────┐
                     ▼                                    │   AllocationSegment    │
  ┌────────────────────────────────────────────────┐      ├────────────────────────┤
  │                    SKUStock                    │      │ - warehouseId: String  │
  ├────────────────────────────────────────────────┤      │ - allocatedQty: int    │
  │ - sku: String                                  │      └────────────────────────┘
  │ - physicalQty: AtomicInteger                   │
  │ - reservedQty, damagedQty: AtomicInteger       │
  ├────────────────────────────────────────────────┤
  │ + reserve(qty, buffer)  «AHA CAS + overbook»   │
  │ + getEffectiveAvailable(buffer)  release/ship  │
  └────────────────────────────────────────────────┘

  AHA: allocate() = distributed 2-PHASE COMMIT. Sort operational hubs by distance, greedily reserve nearest-first, RECORD each
  locked segment. If any remainder is left after all hubs -> RELEASE every reservation and fail (all-or-nothing). Effective
  available = physical - reserved - damaged + floor(physical * buffer%). reserve() uses a CAS loop so no two orders grab the last unit.

  Legend:   ──▶ association    «interface» alert listener    AtomicInteger = CAS counter    buffer = intentional overbooking
`} />
          <ul>
            <li><strong>SKUStock</strong>: Guards physical, reserved, and damaged counts with atomics and reserves via compare-and-set so overselling cannot slip through.</li>
            <li><strong>Warehouse</strong>: A shipping hub with coordinates, an operational flag, and its own SKU inventory map.</li>
            <li><strong>InventoryManager</strong>: Sorts hubs by proximity, reserves across them in phase one, rolls back on shortfall, and fires low-stock alerts.</li>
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
            <li><strong>Observer Pattern</strong>: Registers lightweight stock alert handlers that invoke warnings immediately when inventory limits are crossed.</li>
            <li><strong>Two-Phase Commit (2PC) Pattern</strong>: Multi-warehouse allocation mirrors 2PC logic by locking resources in the preparation phase and rolling back reservations if full count constraints cannot be achieved.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: Decouples physical inventory storage entities (<code>Warehouse</code>, <code>SKUStock</code>) from the logical routing strategies (<code>InventoryManager</code>).</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Proximity Split, Two-Phase Reservation & Overbooking Buffer",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Allocating stock across warehouses is a distributed commit in miniature: an order may draw from several hubs, and the system must never promise more than it can ship, yet it deliberately promises a little extra to offset predictable cancellations.</p>
          <h3>Proximity-First Greedy Split</h3>
          <p>Operational warehouses that carry the SKU are sorted by distance to the destination, then drained greedily nearest first. Each hub contributes the smaller of what remains to allocate and what it has effectively available, producing a split of segments. Greedy-by-distance is optimal for minimizing transit here because any unit pulled from a farther hub could be swapped for a nearer one without increasing the count.</p>
          <h3>Two-Phase Reserve Or Roll Back</h3>
          <p>Partial fulfillment is worse than failure, so allocation mimics two-phase commit. Phase one tentatively reserves units at each chosen hub and records what was locked. If the full quantity is covered, phase two commits. If any remainder is left after all hubs are tried, every tentative reservation is released and the whole allocation fails cleanly. The aha moment is that tracking the locked segments is what makes an all-or-nothing rollback possible across independent warehouses.</p>
          <h3>Overbooking Buffer And CAS Safety</h3>
          <p>Effective availability is physical minus reserved minus damaged, plus a percentage overbooking buffer that intentionally sells slightly beyond stock to counter expected cancellations. Each reservation is applied with a compare-and-set loop on the atomic counter, so concurrent orders cannot both consume the same last unit. The buffer tunes revenue against oversell risk without touching the reservation logic.</p>
          <ol>
            <li>Filter to operational hubs holding the SKU and sort by distance.</li>
            <li>Greedily reserve nearest first, recording each locked segment.</li>
            <li>Commit only if fully covered, otherwise release all reservations.</li>
            <li>Compute availability with an overbooking buffer and reserve via CAS.</li>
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
          <h3>Atomicity & Split Proximity Routing Workflow</h3>
          <ol>
            <li><strong>Filter Operations</strong>: Screen out non-functional warehouses or nodes without the requested catalog item.</li>
            <li><strong>Sort Proximity</strong>: Compute simple distances from destination coordinates to locate the nearest shipping hubs.</li>
            <li><strong>Attempt Reservations (Phase 1)</strong>:
              <ol type="a">
                <li>Check operational nodes sequentially for effective available inventory: <code>Physical - Reserved - Damaged + (Physical * Buffer)</code>.</li>
                <li>Increment reservation count. Keep track of success segments.</li>
              </ol>
            </li>
            <li><strong>Commit or Rollback (Phase 2)</strong>:
              <ol type="a">
                <li>If the entire requested quantity was successfully reserved, commit the order and return split segments.</li>
                <li>If any portion of the quantity remains unallocated, abort: decrement the reserved values back to their pre-lock counts.</li>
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
            Concurrent allocations contend on the same per-SKU counters, so each reservation must be atomic on its own and a failed split must undo only its own holds.
          </p>
          <ul>
            <li><strong>Atomic CAS Registers</strong>: In Java, <code>SKUStock.reserve()</code> recomputes effective availability and applies <code>reservedQty.compareAndSet</code> in a retry loop, so two orders cannot both take the last unit.</li>
            <li><strong>Concurrent Buckets</strong>: Each <code>Warehouse</code> keeps its SKUs in a <code>ConcurrentHashMap</code>, the warehouse and listener lists are copy-on-write, and <code>isOperational</code> is volatile, so updates to separate hubs never block routing.</li>
            <li><strong>Rollback Is Compensation, Not A Lock</strong>: <code>allocate()</code> holds no lock across hubs. A failed split releases its own holds, so a concurrent reader can briefly see the reserved units before they are returned.</li>
            <li><strong>Blueprint Limitation</strong>: The TypeScript and Python blueprints are single-threaded and use plain integers with no lock. A threaded Python port would need a lock around <code>reserve()</code>.</li>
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
          <p>Production reference implementations demonstrating distributed allocation, overbooking buffers, and two-phase atomic locking in Java, TypeScript, and Python.</p>
          <CodeTabs
            java={javaCode}
            typescript={typescriptCode}
            python={pythonCode}
          />
        </div>
      ),
    },
    {
      type: "interactive-simulator",
      title: "Interactive Simulator",
      icon: "❖",
      content: <Simulator />,
    },
    {
      type: "related-concepts",
      title: "Related Problems & Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>Advanced inventory is distributed allocation with atomic reservations and alerting, so it connects to other commerce and coordination designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/85-shopping-cart-merge" className="content-internal-link">Shopping Cart (Guest Merge)</Link> shares stock validation at reservation time.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/87-order-manager" className="content-internal-link">Order Manager</Link> consumes these allocations in the order lifecycle.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/06-movie-booking-bms" className="content-internal-link">Movie Booking (BookMyShow)</Link> shares seat-style reservation under contention.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> fires low-stock alerts to registered listeners.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> separates storage entities from routing logic.</li>
          </ul>
        </div>
      ),
    },
  ],
};

function Simulator() {
  const [warehouses, setWarehouses] = useState<SimWarehouse[]>([
    {
      id: "SEA",
      name: "Seattle Hub (SEA)",
      location: "47.6062,-122.3321",
      isOperational: true,
      inventory: {
        "IPHONE-15": { sku: "IPHONE-15", physicalQty: 10, reservedQty: 2, damagedQty: 1 }
      }
    },
    {
      id: "NYC",
      name: "New York Hub (NYC)",
      location: "40.7128,-74.0060",
      isOperational: true,
      inventory: {
        "IPHONE-15": { sku: "IPHONE-15", physicalQty: 5, reservedQty: 0, damagedQty: 0 }
      }
    },
    {
      id: "AUS",
      name: "Austin Hub (AUS)",
      location: "30.2672,-97.7431",
      isOperational: true,
      inventory: {
        "IPHONE-15": { sku: "IPHONE-15", physicalQty: 8, reservedQty: 3, damagedQty: 2 }
      }
    }
  ]);

  const [destination, setDestination] = useState<string>("LAX");
  const [orderQty, setOrderQty] = useState<number>(5);
  const [bufferPercent, setBufferPercent] = useState<number>(20);
  const [alertThreshold, setAlertThreshold] = useState<number>(8);
  const [logs, setLogs] = useState<string[]>([]);
  const [alertTriggered, setAlertTriggered] = useState<string | null>(null);

  const destCoordinates: Record<string, string> = {
    LAX: "34.0522,-118.2437",
    BOS: "42.3601,-71.0589",
    IAH: "29.7604,-95.3698"
  };

  const getDistance = (locA: string, locB: string) => {
    const [latA, lonA] = locA.split(",").map(Number);
    const [latB, lonB] = locB.split(",").map(Number);
    return Math.sqrt(Math.pow(latA - latB, 2) + Math.pow(lonA - lonB, 2)).toFixed(2);
  };

  const getGlobalStockInfo = () => {
    let physical = 0;
    let reserved = 0;
    let damaged = 0;
    let available = 0;
    let effectiveAvailable = 0;

    warehouses.forEach(wh => {
      if (wh.isOperational) {
        const item = wh.inventory["IPHONE-15"];
        if (item) {
          physical += item.physicalQty;
          reserved += item.reservedQty;
          damaged += item.damagedQty;
          const whAvailable = Math.max(0, item.physicalQty - item.reservedQty - item.damagedQty);
          available += whAvailable;
          const whBuffer = Math.floor(item.physicalQty * (bufferPercent / 100));
          effectiveAvailable += (whAvailable + whBuffer);
        }
      }
    });

    return { physical, reserved, damaged, available, effectiveAvailable };
  };

  const globalInfo = getGlobalStockInfo();

  const handleToggleOperational = (id: string) => {
    setWarehouses(prev =>
      prev.map(wh => (wh.id === id ? { ...wh, isOperational: !wh.isOperational } : wh))
    );
    setLogs(prev => [`🔧 Operational status of ${id} toggled.`, ...prev]);
  };

  const handleUpdatePhysicalQty = (id: string, diff: number) => {
    setWarehouses(prev =>
      prev.map(wh => {
        if (wh.id === id) {
          const item = wh.inventory["IPHONE-15"];
          const newPhysical = Math.max(0, item.physicalQty + diff);
          return {
            ...wh,
            inventory: {
              ...wh.inventory,
              "IPHONE-15": { ...item, physicalQty: newPhysical }
            }
          };
        }
        return wh;
      })
    );
  };

  const handleUpdateDamagedQty = (id: string, diff: number) => {
    setWarehouses(prev =>
      prev.map(wh => {
        if (wh.id === id) {
          const item = wh.inventory["IPHONE-15"];
          const newDamaged = Math.max(0, item.damagedQty + diff);
          return {
            ...wh,
            inventory: {
              ...wh.inventory,
              "IPHONE-15": { ...item, damagedQty: newDamaged }
            }
          };
        }
        return wh;
      })
    );
  };

  const handleAllocateOrder = () => {
    const newLogs: string[] = [];
    newLogs.push(`🚀 Processing allocation request for Qty: ${orderQty} to ${destination}`);

    const destLoc = destCoordinates[destination];
    const activeWhs = warehouses
      .filter(wh => wh.isOperational)
      .map(wh => {
        const dist = Number(getDistance(wh.location, destLoc));
        return { ...wh, dist };
      })
      .sort((a, b) => a.dist - b.dist);

    newLogs.push(`📏 Calculated Warehouse Proximities to ${destination}:`);
    activeWhs.forEach(wh => {
      newLogs.push(`  - ${wh.id}: Distance ${wh.dist} units`);
    });

    let remainingToAllocate = orderQty;
    const proposedReservations: Record<string, number> = {};
    const whStockRefs: Record<string, { available: number; effective: number; item: SimSKU }> = {};

    activeWhs.forEach(wh => {
      const item = wh.inventory["IPHONE-15"];
      if (!item) return;
      const baseAvailable = Math.max(0, item.physicalQty - item.reservedQty - item.damagedQty);
      const buffer = Math.floor(item.physicalQty * (bufferPercent / 100));
      const effective = baseAvailable + buffer;
      whStockRefs[wh.id] = { available: baseAvailable, effective, item };
    });

    newLogs.push(`🔒 Attempting Phase 1 Lock reservations:`);
    for (const wh of activeWhs) {
      if (remainingToAllocate <= 0) break;
      const stock = whStockRefs[wh.id];
      if (!stock || stock.effective <= 0) continue;

      const toAllocate = Math.min(remainingToAllocate, stock.effective);
      proposedReservations[wh.id] = toAllocate;
      remainingToAllocate -= toAllocate;

      const isOverbooked = toAllocate > stock.available;
      newLogs.push(
        `  - Reserved ${toAllocate} units from ${wh.id} (Effective Available: ${stock.effective}${isOverbooked ? ` | ⚠️ Used ${toAllocate - stock.available} from Overbooking Buffer` : ""
        })`
      );
    }

    if (remainingToAllocate > 0) {
      newLogs.push(
        `❌ Phase 2 aborted: Insufficient aggregate inventory. Needed ${orderQty}, missing ${remainingToAllocate} units. Rolling back locks.`
      );
      setLogs(prev => [...newLogs, ...prev]);
      return;
    }

    newLogs.push(`✅ Phase 2 committed: All reservations successfully locked. Order routed.`);

    setWarehouses(prev =>
      prev.map(wh => {
        const allocated = proposedReservations[wh.id];
        if (allocated) {
          const item = wh.inventory["IPHONE-15"];
          return {
            ...wh,
            inventory: {
              ...wh.inventory,
              "IPHONE-15": {
                ...item,
                reservedQty: item.reservedQty + allocated
              }
            }
          };
        }
        return wh;
      })
    );

    let nextAvailable = 0;
    warehouses.forEach(wh => {
      if (wh.isOperational) {
        const item = wh.inventory["IPHONE-15"];
        const alloc = proposedReservations[wh.id] || 0;
        const whAvailable = Math.max(0, item.physicalQty - (item.reservedQty + alloc) - item.damagedQty);
        nextAvailable += whAvailable;
      }
    });

    if (nextAvailable < alertThreshold) {
      setAlertTriggered(
        `🚨 Aggregate Available Stock dropped to ${nextAvailable} (Threshold: ${alertThreshold}). RESTOCK NOW.`
      );
      newLogs.push(`🚨 Alert dispatch: Global stock level below warning limit.`);
    } else {
      setAlertTriggered(null);
    }

    setLogs(prev => [...newLogs, ...prev]);
  };

  const handleShipAll = () => {
    setWarehouses(prev =>
      prev.map(wh => {
        const item = wh.inventory["IPHONE-15"];
        const shipQty = item.reservedQty;
        return {
          ...wh,
          inventory: {
            ...wh.inventory,
            "IPHONE-15": {
              ...item,
              physicalQty: Math.max(0, item.physicalQty - shipQty),
              reservedQty: 0
            }
          }
        };
      })
    );
    setLogs(prev => [`🚚 Shipped all reserved orders and decreased physical stock levels.`, ...prev]);
  };

  const handleReset = () => {
    setWarehouses([
      {
        id: "SEA",
        name: "Seattle Hub (SEA)",
        location: "47.6062,-122.3321",
        isOperational: true,
        inventory: {
          "IPHONE-15": { sku: "IPHONE-15", physicalQty: 10, reservedQty: 2, damagedQty: 1 }
        }
      },
      {
        id: "NYC",
        name: "New York Hub (NYC)",
        location: "40.7128,-74.0060",
        isOperational: true,
        inventory: {
          "IPHONE-15": { sku: "IPHONE-15", physicalQty: 5, reservedQty: 0, damagedQty: 0 }
        }
      },
      {
        id: "AUS",
        name: "Austin Hub (AUS)",
        location: "30.2672,-97.7431",
        isOperational: true,
        inventory: {
          "IPHONE-15": { sku: "IPHONE-15", physicalQty: 8, reservedQty: 3, damagedQty: 2 }
        }
      }
    ]);
    setDestination("LAX");
    setOrderQty(5);
    setBufferPercent(20);
    setAlertThreshold(8);
    setAlertTriggered(null);
    setLogs(["🔄 Simulator state successfully reset."]);
  };

  return (
    <div style={{
      padding: "24px",
      background: "rgba(15, 17, 26, 0.95)",
      borderRadius: "16px",
      border: "1px solid rgba(255, 255, 255, 0.08)",
      color: "#f1f5f9",
      fontFamily: "Inter, sans-serif"
    }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
        <div>
          <h2 style={{ fontSize: "1.5rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "#38bdf8" }}>❖</span> Advanced Inventory Allocation Simulator
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            Distributed multi-warehouse atomic allocations, proximity routing, operational outages, and overbooking limits.
          </p>
        </div>
        <button onClick={handleReset} style={{
          background: "rgba(255,255,255,0.08)",
          border: "none",
          color: "#fff",
          padding: "8px 14px",
          borderRadius: "8px",
          fontSize: "0.8rem",
          cursor: "pointer",
          transition: "background 0.2s"
        }} onMouseEnter={(e) => e.currentTarget.style.background = "rgba(255,255,255,0.15)"}
          onMouseLeave={(e) => e.currentTarget.style.background = "rgba(255,255,255,0.08)"}>
          🔄 Reset Simulator
        </button>
      </div>

      {alertTriggered && (
        <div style={{
          background: "rgba(239, 68, 68, 0.15)",
          border: "1px solid rgba(239, 68, 68, 0.3)",
          color: "#fca5a5",
          padding: "12px 16px",
          borderRadius: "8px",
          fontSize: "0.9rem",
          fontWeight: 550,
          marginBottom: "20px",
          display: "flex",
          alignItems: "center",
          gap: "10px"
        }}>
          <span>{alertTriggered}</span>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: "24px" }}>

        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          <h3 style={{ fontSize: "1.1rem", color: "#38bdf8", margin: "0 0 5px 0" }}>🏢 Distributed Warehouses</h3>

          {warehouses.map(wh => {
            const item = wh.inventory["IPHONE-15"];
            const baseAvailable = Math.max(0, item.physicalQty - item.reservedQty - item.damagedQty);
            const bufferVal = Math.floor(item.physicalQty * (bufferPercent / 100));
            const effectiveAvailable = baseAvailable + bufferVal;

            return (
              <div key={wh.id} style={{
                background: wh.isOperational ? "rgba(255,255,255,0.02)" : "rgba(239, 68, 68, 0.03)",
                border: wh.isOperational ? "1px solid rgba(255,255,255,0.08)" : "1px solid rgba(239, 68, 68, 0.2)",
                borderRadius: "12px",
                padding: "16px",
                transition: "all 0.3s"
              }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
                  <div>
                    <h4 style={{ margin: 0, fontSize: "1rem", color: "#fff", display: "flex", alignItems: "center", gap: "8px" }}>
                      {wh.name}
                      <span style={{
                        fontSize: "0.7rem",
                        padding: "2px 6px",
                        borderRadius: "4px",
                        background: wh.isOperational ? "rgba(16, 185, 129, 0.15)" : "rgba(239, 68, 68, 0.15)",
                        color: wh.isOperational ? "#10b981" : "#ef4444"
                      }}>
                        {wh.isOperational ? "Operational" : "Outage / Inactive"}
                      </span>
                    </h4>
                    <span style={{ fontSize: "0.75rem", color: "#64748b" }}>Coordinates: {wh.location}</span>
                  </div>
                  <button onClick={() => handleToggleOperational(wh.id)} style={{
                    background: wh.isOperational ? "rgba(239, 68, 68, 0.12)" : "rgba(16, 185, 129, 0.12)",
                    border: "none",
                    color: wh.isOperational ? "#f87171" : "#34d399",
                    padding: "6px 12px",
                    borderRadius: "6px",
                    fontSize: "0.75rem",
                    cursor: "pointer"
                  }}>
                    {wh.isOperational ? "Simulate Outage" : "Enable"}
                  </button>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "10px", margin: "12px 0" }}>
                  <div style={{ background: "rgba(0,0,0,0.2)", padding: "8px", borderRadius: "6px", textAlign: "center" }}>
                    <div style={{ fontSize: "0.75rem", color: "#64748b" }}>Physical</div>
                    <div style={{ fontSize: "1.1rem", fontWeight: 700, color: "#fff" }}>{item.physicalQty}</div>
                    <div style={{ display: "flex", justifyContent: "center", gap: "4px", marginTop: "4px" }}>
                      <button onClick={() => handleUpdatePhysicalQty(wh.id, -1)} style={{ background: "none", border: "none", color: "#94a3b8", cursor: "pointer", fontSize: "0.8rem" }}>-</button>
                      <button onClick={() => handleUpdatePhysicalQty(wh.id, 1)} style={{ background: "none", border: "none", color: "#94a3b8", cursor: "pointer", fontSize: "0.8rem" }}>+</button>
                    </div>
                  </div>
                  <div style={{ background: "rgba(0,0,0,0.2)", padding: "8px", borderRadius: "6px", textAlign: "center" }}>
                    <div style={{ fontSize: "0.75rem", color: "#64748b" }}>Reserved</div>
                    <div style={{ fontSize: "1.1rem", fontWeight: 700, color: "#38bdf8" }}>{item.reservedQty}</div>
                  </div>
                  <div style={{ background: "rgba(0,0,0,0.2)", padding: "8px", borderRadius: "6px", textAlign: "center" }}>
                    <div style={{ fontSize: "0.75rem", color: "#64748b" }}>Damaged</div>
                    <div style={{ fontSize: "1.1rem", fontWeight: 700, color: "#f87171" }}>{item.damagedQty}</div>
                    <div style={{ display: "flex", justifyContent: "center", gap: "4px", marginTop: "4px" }}>
                      <button onClick={() => handleUpdateDamagedQty(wh.id, -1)} style={{ background: "none", border: "none", color: "#94a3b8", cursor: "pointer", fontSize: "0.8rem" }}>-</button>
                      <button onClick={() => handleUpdateDamagedQty(wh.id, 1)} style={{ background: "none", border: "none", color: "#94a3b8", cursor: "pointer", fontSize: "0.8rem" }}>+</button>
                    </div>
                  </div>
                  <div style={{ background: "rgba(56, 189, 248, 0.05)", border: "1px solid rgba(56, 189, 248, 0.15)", padding: "8px", borderRadius: "6px", textAlign: "center" }}>
                    <div style={{ fontSize: "0.75rem", color: "#38bdf8" }}>Effective Avail.</div>
                    <div style={{ fontSize: "1.1rem", fontWeight: 700, color: "#34d399" }}>{effectiveAvailable}</div>
                    <div style={{ fontSize: "0.65rem", color: "#64748b" }}>(Buffer incl: +{bufferVal})</div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          <h3 style={{ fontSize: "1.1rem", color: "#38bdf8", margin: "0" }}>⚙️ Control Center</h3>

          <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: "12px", padding: "16px" }}>

            <div style={{ marginBottom: "16px" }}>
              <label style={{ fontSize: "0.8rem", color: "#94a3b8", display: "block", marginBottom: "6px" }}>Target Order Destination</label>
              <select value={destination} onChange={(e) => setDestination(e.target.value)} style={{
                width: "100%",
                background: "rgba(0,0,0,0.3)",
                border: "1px solid rgba(255,255,255,0.15)",
                color: "#fff",
                padding: "8px 12px",
                borderRadius: "6px",
                fontSize: "0.85rem",
                outline: "none"
              }}>
                <option value="LAX">Los Angeles (LAX) - Close to Seattle</option>
                <option value="BOS">Boston (BOS) - Close to New York</option>
                <option value="IAH">Houston (IAH) - Close to Austin</option>
              </select>
            </div>

            <div style={{ marginBottom: "16px" }}>
              <label style={{ fontSize: "0.8rem", color: "#94a3b8", display: "block", marginBottom: "6px" }}>Allocation Order Qty</label>
              <input type="number" min="1" max="30" value={orderQty} onChange={(e) => setOrderQty(Math.max(1, Number(e.target.value)))} style={{
                width: "100%",
                background: "rgba(0,0,0,0.3)",
                border: "1px solid rgba(255,255,255,0.15)",
                color: "#fff",
                padding: "8px 12px",
                borderRadius: "6px",
                fontSize: "0.85rem",
                outline: "none"
              }} />
            </div>

            <div style={{ marginBottom: "16px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "6px" }}>
                <span>Overbooking Buffer</span>
                <span style={{ color: "#38bdf8", fontWeight: "bold" }}>{bufferPercent}%</span>
              </div>
              <input type="range" min="0" max="50" step="5" value={bufferPercent} onChange={(e) => setBufferPercent(Number(e.target.value))} style={{
                width: "100%",
                accentColor: "#38bdf8",
                cursor: "pointer"
              }} />
            </div>

            <div style={{ marginBottom: "20px" }}>
              <label style={{ fontSize: "0.8rem", color: "#94a3b8", display: "block", marginBottom: "6px" }}>Aggregate Low-Stock Warning Threshold</label>
              <input type="number" min="0" max="25" value={alertThreshold} onChange={(e) => setAlertThreshold(Math.max(0, Number(e.target.value)))} style={{
                width: "100%",
                background: "rgba(0,0,0,0.3)",
                border: "1px solid rgba(255,255,255,0.15)",
                color: "#fff",
                padding: "8px 12px",
                borderRadius: "6px",
                fontSize: "0.85rem",
                outline: "none"
              }} />
            </div>

            <div style={{ display: "flex", gap: "10px" }}>
              <button onClick={handleAllocateOrder} style={{
                flex: 1,
                background: "#0284c7",
                color: "#fff",
                border: "none",
                padding: "10px 14px",
                borderRadius: "8px",
                fontWeight: 600,
                fontSize: "0.85rem",
                cursor: "pointer",
                transition: "background 0.2s"
              }} onMouseEnter={(e) => e.currentTarget.style.background = "#0369a1"}
                onMouseLeave={(e) => e.currentTarget.style.background = "#0284c7"}>
                ⚡ Allocate Order
              </button>

              <button onClick={handleShipAll} style={{
                background: "rgba(16, 185, 129, 0.15)",
                color: "#34d399",
                border: "1px solid rgba(16, 185, 129, 0.3)",
                padding: "10px 14px",
                borderRadius: "8px",
                fontWeight: 600,
                fontSize: "0.85rem",
                cursor: "pointer",
                transition: "background 0.2s"
              }} onMouseEnter={(e) => e.currentTarget.style.background = "rgba(16, 185, 129, 0.25)"}
                onMouseLeave={(e) => e.currentTarget.style.background = "rgba(16, 185, 129, 0.15)"}>
                🚚 Ship Orders
              </button>
            </div>

          </div>

          <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: "12px", padding: "16px" }}>
            <h4 style={{ margin: "0 0 10px 0", fontSize: "0.9rem", color: "#fff" }}>📈 Combined Global View (iPhone 15 Pro)</h4>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", fontSize: "0.8rem" }}>
              <div>Aggregated Available: <span style={{ color: "#34d399", fontWeight: 700 }}>{globalInfo.available}</span></div>
              <div>Buffer Effective: <span style={{ color: "#38bdf8", fontWeight: 700 }}>{globalInfo.effectiveAvailable}</span></div>
              <div>Aggregated Reserved: <span style={{ color: "#eab308", fontWeight: 700 }}>{globalInfo.reserved}</span></div>
              <div>Aggregated Damaged: <span style={{ color: "#ef4444", fontWeight: 700 }}>{globalInfo.damaged}</span></div>
            </div>
          </div>

          <div style={{ background: "rgba(0,0,0,0.3)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: "12px", padding: "16px" }}>
            <h4 style={{ margin: "0 0 10px 0", fontSize: "0.9rem", color: "#38bdf8", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span>📜 Real-Time Routing Logs</span>
              <button onClick={() => setLogs([])} style={{ background: "none", border: "none", color: "#64748b", cursor: "pointer", fontSize: "0.75rem" }}>Clear</button>
            </h4>
            <div style={{
              height: "160px",
              overflowY: "auto",
              fontSize: "0.75rem",
              fontFamily: "monospace",
              color: "#a7f3d0",
              display: "flex",
              flexDirection: "column",
              gap: "4px"
            }}>
              {logs.length === 0 ? (
                <div style={{ color: "#64748b", textAlign: "center", paddingTop: "50px" }}>No logs recorded yet. Click Allocate Order above!</div>
              ) : (
                logs.map((log, index) => (
                  <div key={index} style={{ whiteSpace: "pre-wrap" }}>{log}</div>
                ))
              )}
            </div>
          </div>

        </div>

      </div>
    </div>
  );
}
