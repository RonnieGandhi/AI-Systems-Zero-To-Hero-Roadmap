import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { LazySimulator } from "@/content/machine-coding/simulators";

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

export const content: ProblemContent = {
  slug: "86-inventory-advanced",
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
      { pattern: "Two-Phase Commit", where: "`InventoryManager.allocate()` reserves hubs in order and rolls them back when allocation fails." },
      { pattern: "Observer", where: "`StockAlertListener.onLowStock()` reports when total stock for a SKU falls below its threshold." },
      { pattern: "Single Responsibility", where: "`Warehouse` and `SKUStock` store stock, while `InventoryManager` chooses allocation." },
    ],
    keyIdea: "A multi-warehouse order reserves stock from nearby hubs and records every reservation. If any hub cannot supply enough, all earlier reservations are released.",
    hazard: "Two orders could take the last unit. `SKUStock.reserve()` recalculates availability and updates `reservedQty` with compare-and-swap. Failed allocation releases every reserved segment.",
    extensions: [
      "Configure a separate overbooking buffer for each SKU.",
      "Release reservations that are not shipped before their expiry.",
      "Choose hubs by shipping cost or delivery deadline instead of distance alone.",
    ],
  },
  variantOf: { slug: "24-inventory-management", baseTitle: "Inventory Management", relation: "extension", same: "Stock is reserved before it is sold and can be released, and Observer listeners are told when stock drops below a configured threshold.", changes: ["Stock is spread across warehouses, so an order is split nearest-first and rolled back in full if any quantity is left over.", "An overbooking buffer lets effective availability exceed physical stock, which the base never allows.", "Stock is counted as physical, reserved and damaged, and there is no TTL sweeper, so unshipped holds are not reclaimed automatically.", "Low-stock alerts watch the global total across operational warehouses instead of one product's count."] },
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
          <p>The inventory manager coordinates many warehouses, each holding per-SKU atomic counters, and runs a two-phase allocation that returns a result split into per-warehouse segments while notifying alert listeners.</p>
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
                                  │ + allocate(sku, qty, destination)  «2-phase + proximity»      │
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
  │ + reserve(qty, buffer)  «CAS + overbook»       │
  │ + getEffectiveAvailable(buffer)  release/ship  │
  └────────────────────────────────────────────────┘

  Key idea: allocate() = distributed 2-PHASE COMMIT. Sort operational hubs by distance, greedily reserve nearest-first, RECORD each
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
      content: <LazySimulator slug="86-inventory-advanced" />,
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
    }
  ],
};
